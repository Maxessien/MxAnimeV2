import asyncio
from os import environ
from typing import Union

from dotenv import load_dotenv
from flask import Flask, jsonify, request
from models.types import PikPakFileInfo, PikpakAuthException
from pikpakapi import PikPakApi, PikpakException
from utils.util import PIKPAK_CREDENTIALS, parse_pikpak_info, pikpak_auth

load_dotenv()

pikpak: PikPakApi

app = Flask(__name__)

async def assign():
    global pikpak
    pikpak = await pikpak_auth()

asyncio.run(assign())


@app.route("/task", methods=["POST"])
async def add_task():
    global pikpak

    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400

    mag_uri = body.get("magUri")
    if not isinstance(mag_uri, str) or not mag_uri.strip():
        return jsonify({"error": "A non-empty magnet URI is required"}), 400

    try:
        creds = PIKPAK_CREDENTIALS["creds"]
        previous_idx = PIKPAK_CREDENTIALS["curr_idx"]
        curr_idx = previous_idx
        while curr_idx < len(creds) and creds[curr_idx]["remaining_use"] <= 0:
            curr_idx += 1

        if curr_idx >= len(creds):
            raise PikpakAuthException

        PIKPAK_CREDENTIALS["curr_idx"] = curr_idx
        if curr_idx != previous_idx:
            pikpak = await pikpak_auth()

        account_idx = PIKPAK_CREDENTIALS["curr_idx"]
        result = await pikpak.offline_download(file_url=mag_uri.strip())
        creds[account_idx]["remaining_use"] -= 1

        return jsonify(result.get("task")), 201
    except PikpakAuthException:
        return jsonify({"error": "No PikPak accounts have available task quota"}), 503
    except PikpakException as err:
        return jsonify(err), 500


@app.route("/status", methods=["GET"])
async def get_status():
    try:
        (file_id, task_id) = (request.args.get("file_id"), request.args.get("task_id"))

        if not task_id:
            return jsonify("id missing"), 500

        off_list = dict(
            await pikpak.offline_list(
                phase=[
                    "PHASE_TYPE_RUNNING",
                    "PHASE_TYPE_ERROR",
                    "PHASE_TYPE_COMPLETE",
                    "PHASE_TYPE_PENDING",
                ]
            )
        )

        itm: Union[PikPakFileInfo, None] = None
        info = None

        tasks: list[PikPakFileInfo] = off_list.get("tasks")

        if tasks:
            for tsk in tasks:
                if tsk["id"] == task_id:
                    itm = tsk

        if not itm:
            return jsonify("Download not found"), 404
        elif itm.get("phase") == "PHASE_TYPE_ERROR":
            return jsonify("Download failed"), 500
        elif itm.get("phase") == "PHASE_TYPE_COMPLETE":
            info = await pikpak.get_download_url(itm.get("file_id"))

        return jsonify(
            {
                "status": "done"
                if itm.get("phase") == "PHASE_TYPE_COMPLETE"
                else "downloading",
                "info": parse_pikpak_info(info) if info else None,
            }
        )
    except PikpakException as err:
        return jsonify(err), 500


if __name__ == "__main__":
    app.run(
        "0.0.0.0",
        int(environ.get("PORT") or "5000"),
        int(environ.get("PORT") or 5000) > 0,
    )
